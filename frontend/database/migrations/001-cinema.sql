CREATE TABLE Users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT UNIQUE COLLATE NOCASE,
  role TEXT NOT NULL CHECK(role IN ('customer','admin')),
  password_hash TEXT,
  CHECK ((email IS NOT NULL AND password_hash IS NOT NULL)
      OR (email IS NULL AND password_hash IS NULL AND role='customer'))
) STRICT;

CREATE TABLE Movies (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  genre TEXT NOT NULL,
  minutes INTEGER NOT NULL CHECK(minutes > 0)
) STRICT;

CREATE TABLE Shows (
  id TEXT PRIMARY KEY,
  movie_id INTEGER NOT NULL REFERENCES Movies(id),
  cinema TEXT NOT NULL,
  starts_at TEXT NOT NULL,
  price_paisa INTEGER NOT NULL CHECK(price_paisa > 0),
  UNIQUE(cinema, starts_at)
) STRICT;

CREATE TABLE Seats (
  id TEXT PRIMARY KEY,
  row TEXT NOT NULL CHECK(row IN ('A','B','C','D')),
  col INTEGER NOT NULL CHECK(col BETWEEN 1 AND 5),
  CHECK(id = row || col),
  UNIQUE(row,col)
) STRICT;

CREATE TABLE Reservations (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES Users(id),
  show_id TEXT NOT NULL REFERENCES Shows(id),
  seat_id TEXT NOT NULL REFERENCES Seats(id),
  state TEXT NOT NULL CHECK(state IN ('LOCKED','RELEASED','EXPIRED','PAYMENT_PENDING','BOOKED','FAILED')),
  created_ms INTEGER NOT NULL,
  expires_ms INTEGER,
  CHECK((state='LOCKED' AND expires_ms IS NOT NULL AND expires_ms=created_ms+60000)
     OR (state<>'LOCKED' AND expires_ms IS NULL))
) STRICT;
CREATE UNIQUE INDEX one_active_seat ON Reservations(show_id,seat_id)
  WHERE state IN ('LOCKED','PAYMENT_PENDING','BOOKED');
CREATE INDEX due_holds ON Reservations(expires_ms) WHERE state='LOCKED';
CREATE INDEX customer_history ON Reservations(user_id,show_id);

CREATE TABLE Payments (
  transaction_ref TEXT PRIMARY KEY,
  reservation_id TEXT NOT NULL UNIQUE REFERENCES Reservations(id),
  amount_paisa INTEGER NOT NULL CHECK(amount_paisa > 0),
  currency TEXT NOT NULL CHECK(currency='PKR'),
  merchant_ref TEXT NOT NULL,
  created_at TEXT NOT NULL,
  verified_at TEXT,
  booking_id TEXT UNIQUE,
  status TEXT NOT NULL CHECK(status IN ('PENDING','VERIFIED_SUCCESS','VERIFIED_FAILURE')),
  CHECK((status='PENDING') = (verified_at IS NULL)),
  CHECK((status='VERIFIED_SUCCESS') = (booking_id IS NOT NULL))
) STRICT;

CREATE TRIGGER start_payment BEFORE INSERT ON Payments
WHEN NEW.status <> 'PENDING' OR NOT EXISTS (
  SELECT 1 FROM Reservations r JOIN Shows s ON s.id=r.show_id
  WHERE r.id=NEW.reservation_id AND r.state='LOCKED' AND s.price_paisa=NEW.amount_paisa
)
BEGIN
  SELECT RAISE(ABORT,'Payment requires a matching hold and price');
END;
CREATE TRIGGER protect_hold AFTER INSERT ON Payments
BEGIN
  UPDATE Reservations SET state='PAYMENT_PENDING', expires_ms=NULL WHERE id=NEW.reservation_id;
END;
CREATE TRIGGER verify_once BEFORE UPDATE ON Payments
WHEN OLD.status <> 'PENDING' OR NEW.status='PENDING'
  OR NEW.reservation_id<>OLD.reservation_id OR NEW.transaction_ref<>OLD.transaction_ref
  OR NEW.amount_paisa<>OLD.amount_paisa OR NEW.merchant_ref<>OLD.merchant_ref
  OR NOT EXISTS (SELECT 1 FROM Reservations WHERE id=OLD.reservation_id AND state='PAYMENT_PENDING')
BEGIN
  SELECT RAISE(ABORT,'Invalid payment transition');
END;
CREATE TRIGGER settle_payment AFTER UPDATE OF status ON Payments
BEGIN
  UPDATE Reservations SET state=CASE NEW.status WHEN 'VERIFIED_SUCCESS' THEN 'BOOKED' ELSE 'FAILED' END
    WHERE id=NEW.reservation_id;
END;
CREATE TRIGGER protect_reservation BEFORE UPDATE ON Reservations
WHEN OLD.state NOT IN ('LOCKED','PAYMENT_PENDING')
  OR OLD.user_id<>NEW.user_id OR OLD.seat_id<>NEW.seat_id OR OLD.show_id<>NEW.show_id
  OR (OLD.state='LOCKED' AND NEW.state NOT IN ('PAYMENT_PENDING','EXPIRED','RELEASED'))
  OR (OLD.state='PAYMENT_PENDING' AND NEW.state NOT IN ('BOOKED','FAILED'))
  OR (NEW.state IN ('PAYMENT_PENDING','BOOKED','FAILED') AND NOT EXISTS (
    SELECT 1 FROM Payments WHERE reservation_id=OLD.id AND status=CASE NEW.state
      WHEN 'PAYMENT_PENDING' THEN 'PENDING' WHEN 'BOOKED' THEN 'VERIFIED_SUCCESS' ELSE 'VERIFIED_FAILURE' END))
BEGIN
  SELECT RAISE(ABORT,'Invalid reservation transition');
END;

CREATE TABLE Watchlist (
  user_id TEXT NOT NULL REFERENCES Users(id),
  movie_id INTEGER NOT NULL REFERENCES Movies(id),
  added_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(user_id,movie_id)
) STRICT;

CREATE TABLE Reviews (
  user_id TEXT NOT NULL REFERENCES Users(id),
  movie_id INTEGER NOT NULL REFERENCES Movies(id),
  rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5),
  comment TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(user_id,movie_id)
) STRICT;

#pragma once
#include <chrono>
#include <mutex>
#include <map>
#include <string>
#include <vector>

enum class State { Available, Locked, PaymentPending, Booked };
enum class VerifiedOutcome { Success, DefinitiveFailure, Unknown };

// Educational, single-process, in-memory prototype. Only a trusted gateway
// adapter may call applyVerifiedOutcome in a future web implementation.
class SeatManager {
    using Clock = std::chrono::steady_clock;
    struct Seat {
        State state = State::Available;
        std::string owner, reservation, transaction, booking;
        Clock::time_point expires{};
    };
    std::mutex mutex_;
    std::map<std::string, Seat> seats_;
    std::map<std::string, VerifiedOutcome> terminal_;
    unsigned long sequence_ = 0;
    const std::chrono::milliseconds duration_;
    bool expire(Seat& s) {
        if (s.state == State::Locked && Clock::now() >= s.expires) {
            s = Seat{}; return true;
        }
        return false;
    }
public:
    explicit SeatManager(std::chrono::milliseconds duration = std::chrono::seconds(60))
        : duration_(duration) {
        for(char r='A'; r<='D'; ++r)
            for(int c=1;c<=5;++c) seats_.emplace(std::string(1,r)+std::to_string(c),Seat{});
    }
    std::string reserve(const std::string& id, const std::string& user) {
        std::lock_guard<std::mutex> lock(mutex_);
        auto i=seats_.find(id);
        if(i==seats_.end() || user.empty()) return {};
        auto& s=i->second; expire(s);
        if(s.state!=State::Available) return {};
        s.state=State::Locked; s.owner=user;
        s.reservation="R-"+std::to_string(++sequence_);
        s.expires=Clock::now()+duration_;
        return s.reservation;
    }
    std::string beginPayment(const std::string& id, const std::string& user,
                             const std::string& reservation) {
        std::lock_guard<std::mutex> lock(mutex_);
        auto i=seats_.find(id); if(i==seats_.end()) return {};
        auto& s=i->second; expire(s);
        if(s.owner!=user || s.reservation!=reservation || reservation.empty()) return {};
        if(s.state==State::PaymentPending) return s.transaction;
        if(s.state!=State::Locked) return {};
        s.transaction="T-"+std::to_string(++sequence_);
        s.state=State::PaymentPending; return s.transaction;
    }
    bool release(const std::string& id, const std::string& user, const std::string& reservation) {
        std::lock_guard<std::mutex> lock(mutex_);
        auto i=seats_.find(id); if(i==seats_.end()) return false;
        auto& s=i->second; expire(s);
        if(s.state!=State::Locked || s.owner!=user || s.reservation!=reservation) return false;
        s=Seat{}; return true;
    }
    bool applyVerifiedOutcome(const std::string& transaction, int verifiedPaisa, VerifiedOutcome outcome) {
        std::lock_guard<std::mutex> lock(mutex_);
        if(transaction.empty() || verifiedPaisa!=50000) return false;
        auto t=terminal_.find(transaction);
        if(t!=terminal_.end()) return t->second==outcome; // duplicate terminal response
        for(auto& pair: seats_) {
            auto& s=pair.second;
            if(s.state!=State::PaymentPending || s.transaction!=transaction) continue;
            if(outcome==VerifiedOutcome::Unknown) return true;
            terminal_.emplace(transaction,outcome);
            if(outcome==VerifiedOutcome::Success) {
                s.state=State::Booked; s.booking="B-"+std::to_string(++sequence_);
            } else s=Seat{};
            return true;
        }
        return false;
    }
    State status(const std::string& id) {
        std::lock_guard<std::mutex> lock(mutex_);
        auto& s=seats_.at(id); expire(s); return s.state;
    }
    void sweepExpired() {
        std::lock_guard<std::mutex> lock(mutex_);
        for(auto& pair: seats_) expire(pair.second);
    }
};

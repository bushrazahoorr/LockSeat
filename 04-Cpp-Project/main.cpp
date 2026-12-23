#include "SeatManager.hpp"
#include <atomic>
#include <cassert>
#include <iostream>
#include <thread>
#include <vector>
int main() {
    using namespace std::chrono_literals;
    SeatManager manager;
    std::atomic<int> ready{0}, accepted{0}, rejected{0};
    std::atomic<bool> start{false};
    std::vector<std::thread> workers;
    for(int n=0;n<50;++n) workers.emplace_back([&,n]{
        ++ready;
        while(!start.load()) std::this_thread::yield();
        if(manager.reserve("A3","User"+std::to_string(n)).empty()) ++rejected;
        else ++accepted;
    });
    while(ready.load()!=50) std::this_thread::yield();
    start=true;
    for(auto& thread:workers) thread.join();
    std::cout << "Concurrent attempts: 50\nAccepted: " << accepted
              << "\nRejected: " << rejected << "\n";
    assert(accepted==1 && rejected==49);
    SeatManager pay(100ms); // short timeout for testing
    auto r=pay.reserve("B2","A");
    assert(!r.empty());
    assert(pay.beginPayment("B2","B",r).empty());
    auto tx=pay.beginPayment("B2","A",r);
    assert(!tx.empty() && pay.beginPayment("B2","A",r)==tx);
    std::this_thread::sleep_for(150ms);
    pay.sweepExpired();
    assert(pay.status("B2")==State::PaymentPending);
    assert(pay.reserve("B2","B").empty());
    assert(!pay.applyVerifiedOutcome(tx,49999,VerifiedOutcome::Success));
    assert(pay.applyVerifiedOutcome(tx,50000,VerifiedOutcome::Unknown));
    assert(pay.status("B2")==State::PaymentPending);
    assert(pay.applyVerifiedOutcome(tx,50000,VerifiedOutcome::Success));
    assert(pay.applyVerifiedOutcome(tx,50000,VerifiedOutcome::Success));
    assert(pay.status("B2")==State::Booked);
    assert(pay.reserve("B2","B").empty());
    auto r2=pay.reserve("C1","A"); auto tx2=pay.beginPayment("C1","A",r2);
    assert(pay.applyVerifiedOutcome(tx2,50000,VerifiedOutcome::DefinitiveFailure));
    assert(pay.status("C1")==State::Available);
    assert(pay.reserve("C1","B")!="");
    assert(!pay.applyVerifiedOutcome(tx2,50000,VerifiedOutcome::Success));
    auto r3=pay.reserve("D1","A");
    assert(!pay.release("D1","B",r3));
    assert(pay.release("D1","A",r3));
    assert(pay.status("D1")==State::Available);
    assert(!pay.reserve("A1","A").empty());
    std::this_thread::sleep_for(150ms);
    pay.sweepExpired();
    assert(pay.status("A1")==State::Available);
    std::cout << "PASS: ownership, timeout, protected pending payment, wrong amount, "
                 "verified success, duplicate response, failure, late contradictory response, and release.\n";
}

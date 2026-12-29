package com.example.loans.adapters.web;

import com.example.loans.application.BorrowBook;
import com.example.loans.domain.Loan;
import java.time.LocalDate;
import java.util.UUID;

record LoanResponse(UUID id, UUID memberId, UUID bookId, LocalDate borrowedOn, LocalDate dueOn, String receipt) {

    static LoanResponse of(BorrowBook.Result result) {
        Loan loan = result.loan();
        return new LoanResponse(loan.id(), loan.memberId(), loan.bookId(), loan.borrowedOn(), loan.dueOn(), result.receipt());
    }
}

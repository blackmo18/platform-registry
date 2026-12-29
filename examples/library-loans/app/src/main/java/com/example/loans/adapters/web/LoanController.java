package com.example.loans.adapters.web;

import com.example.loans.application.BorrowBook;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/loans")
class LoanController {

    private final BorrowBook borrowBook;

    LoanController(BorrowBook borrowBook) {
        this.borrowBook = borrowBook;
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    LoanResponse borrowBook(@Valid @RequestBody LoanRequest request) {
        return LoanResponse.of(borrowBook.borrowBook(new BorrowBook.Request(request.memberId(), request.bookId(), request.receipt().form)));
    }
}

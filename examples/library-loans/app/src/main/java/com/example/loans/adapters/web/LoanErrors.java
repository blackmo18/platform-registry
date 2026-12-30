package com.example.loans.adapters.web;

import com.example.loans.application.LoanRejected;
import com.example.loans.application.port.BookCatalog.CatalogUnavailable;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

@RestControllerAdvice
class LoanErrors {

    private static final Logger log = LoggerFactory.getLogger(LoanErrors.class);

    @ExceptionHandler
    ProblemDetail rejected(LoanRejected e) {
        HttpStatus status = switch (e) {
            case LoanRejected.UnknownBook b -> HttpStatus.UNPROCESSABLE_ENTITY;
            case LoanRejected.UnknownMember m -> HttpStatus.UNPROCESSABLE_ENTITY;
            case LoanRejected.MayNotBorrow r -> HttpStatus.CONFLICT;
            case LoanRejected.NoCopyLeft c -> HttpStatus.CONFLICT;
        };
        return ProblemDetail.forStatusAndDetail(status, e.getMessage());
    }

    @ExceptionHandler
    ProblemDetail unavailable(CatalogUnavailable e) {
        log.warn("No loan was made: {}", e.getMessage(), e);
        return ProblemDetail.forStatusAndDetail(HttpStatus.SERVICE_UNAVAILABLE, "Books can't be lent right now. Try again later.");
    }
}

package com.example.loans.domain;

import java.math.BigDecimal;
import java.util.Optional;
import java.util.UUID;

public record Member(UUID id, MemberType type, boolean blocked) {

    static final int MAX_BOOKS = 5;
    static final BigDecimal MAX_FINES = new BigDecimal("10.00");

    /** The first reason not to lend to this member, or empty if they may borrow. */
    public Optional<Refusal> refusal(int booksOut, BigDecimal unpaidFines) {
        if (blocked) return Optional.of(Refusal.BLOCKED);
        if (booksOut >= MAX_BOOKS) return Optional.of(Refusal.TOO_MANY_BOOKS);
        if (unpaidFines.compareTo(MAX_FINES) > 0) return Optional.of(Refusal.UNPAID_FINES);
        return Optional.empty();
    }
}

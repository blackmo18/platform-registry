package com.example.loans.domain;

import java.time.format.DateTimeFormatter;
import java.util.Locale;

/** For the app: one sentence. */
record MessageReceipt(Book book, Loan loan) implements Receipt {

    private static final DateTimeFormatter DAY = DateTimeFormatter.ofPattern("d MMMM yyyy", Locale.ENGLISH);

    @Override
    public String text() {
        return "Please return \"" + book.title() + "\" by " + DAY.format(loan.dueOn()) + ".";
    }
}

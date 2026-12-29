package com.example.loans.domain;

import java.time.LocalDate;

/** How long one type of member may keep a book. */
public interface LoanPeriod {

    MemberType memberType();

    LocalDate dueOn(LocalDate borrowedOn);
}

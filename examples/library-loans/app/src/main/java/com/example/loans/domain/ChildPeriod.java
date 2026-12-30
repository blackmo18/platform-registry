package com.example.loans.domain;

import java.time.LocalDate;

public final class ChildPeriod implements LoanPeriod {

    @Override
    public MemberType memberType() {
        return MemberType.CHILD;
    }

    @Override
    public LocalDate dueOn(LocalDate borrowedOn) {
        return borrowedOn.plusDays(14);
    }
}

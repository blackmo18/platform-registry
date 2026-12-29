package com.example.loans.domain;

import java.time.LocalDate;

public final class AdultPeriod implements LoanPeriod {

    @Override
    public MemberType memberType() {
        return MemberType.ADULT;
    }

    @Override
    public LocalDate dueOn(LocalDate borrowedOn) {
        return borrowedOn.plusDays(21);
    }
}

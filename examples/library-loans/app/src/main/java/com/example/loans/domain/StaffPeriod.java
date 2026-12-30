package com.example.loans.domain;

import java.time.LocalDate;
import java.time.Month;

/** Staff keep a book until the end of the half-year, or of the next one when this one is nearly over. */
public final class StaffPeriod implements LoanPeriod {

    private static final int MIN_DAYS = 14;

    @Override
    public MemberType memberType() {
        return MemberType.STAFF;
    }

    @Override
    public LocalDate dueOn(LocalDate borrowedOn) {
        LocalDate end = endOfHalfYear(borrowedOn);
        return end.isBefore(borrowedOn.plusDays(MIN_DAYS)) ? endOfHalfYear(end.plusDays(1)) : end;
    }

    private static LocalDate endOfHalfYear(LocalDate day) {
        return day.getMonthValue() <= 6 ? LocalDate.of(day.getYear(), Month.JUNE, 30) : LocalDate.of(day.getYear(), Month.DECEMBER, 31);
    }
}

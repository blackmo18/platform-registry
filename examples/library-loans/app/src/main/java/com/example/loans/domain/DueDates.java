package com.example.loans.domain;

import java.time.LocalDate;
import java.util.EnumMap;
import java.util.List;
import java.util.Map;

/** Picks the loan period of a member's type. Can't be made unless every type has exactly one. */
public final class DueDates {

    private final Map<MemberType, LoanPeriod> periods = new EnumMap<>(MemberType.class);

    public DueDates(List<LoanPeriod> all) {
        for (LoanPeriod period : all) {
            if (periods.put(period.memberType(), period) != null) {
                throw new IllegalStateException("Two loan periods for member type " + period.memberType());
            }
        }
        for (MemberType type : MemberType.values()) {
            if (!periods.containsKey(type)) throw new IllegalStateException("No loan period for member type " + type);
        }
    }

    public LocalDate dueOn(MemberType type, LocalDate borrowedOn) {
        return periods.get(type).dueOn(borrowedOn);
    }
}

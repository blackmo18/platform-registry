package com.example.loans.domain;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.LocalDate;
import java.util.List;
import java.util.stream.Stream;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.MethodSource;

class LoanPeriodTest {

    static Stream<LoanPeriod> everyPeriod() {
        return Stream.of(new ChildPeriod(), new AdultPeriod(), new StaffPeriod());
    }

    /** The same test for every variant: whoever borrows, on any day, gets at least 14 days. */
    @ParameterizedTest
    @MethodSource("everyPeriod")
    void givesAtLeastTwoWeeksOnAnyDay(LoanPeriod period) {
        LocalDate.of(2027, 1, 1).datesUntil(LocalDate.of(2029, 1, 1))
                .forEach(day -> assertThat(period.dueOn(day)).as("borrowed on %s", day).isAfterOrEqualTo(day.plusDays(14)));
    }

    @ParameterizedTest
    @CsvSource({
        "CHILD, 2027-01-04, 2027-01-18",
        "ADULT, 2027-01-04, 2027-01-25",
        "STAFF, 2027-01-04, 2027-06-30",
        "STAFF, 2027-06-16, 2027-06-30", // exactly 14 days left
        "STAFF, 2027-06-17, 2027-12-31", // 13 left: the next half-year
        "STAFF, 2027-07-01, 2027-12-31",
        "STAFF, 2027-12-31, 2028-06-30",
    })
    void picksThePeriodOfTheMemberType(MemberType type, LocalDate borrowedOn, LocalDate dueOn) {
        assertThat(new DueDates(everyPeriod().toList()).dueOn(type, borrowedOn)).isEqualTo(dueOn);
    }

    @Test
    void aTypeWithoutAPeriodFailsWhenTheAppIsPutTogether() {
        assertThatThrownBy(() -> new DueDates(List.of(new ChildPeriod(), new AdultPeriod())))
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("STAFF");
    }

    @Test
    void twoPeriodsForOneTypeFailToo() {
        assertThatThrownBy(() -> new DueDates(List.of(new ChildPeriod(), new ChildPeriod(), new AdultPeriod(), new StaffPeriod())))
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("CHILD");
    }
}

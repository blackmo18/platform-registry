package com.example.loans.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.example.loans.application.port.BookCatalog;
import com.example.loans.application.port.LoanStore;
import com.example.loans.domain.*;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;

/** Every lending rule, without Spring, HTTP or a database. */
class BorrowBookTest {

    private static final UUID MEMBER = UUID.randomUUID();
    private static final UUID BOOK = UUID.randomUUID();

    private Member member = new Member(MEMBER, MemberType.ADULT, false);
    private int booksOut = 0;
    private String fines = "0";
    private BookCatalog catalog = id -> Optional.of(new Book(id, "Emma", 2)).filter(b -> id.equals(BOOK));
    private boolean copyLeft = true;
    private final List<Loan> saved = new ArrayList<>();

    private BorrowBook.Result borrow(UUID memberId, UUID bookId) {
        MemberStanding standing = new MemberStanding(id -> Optional.of(member).filter(m -> m.id().equals(id)), id -> booksOut, id -> new BigDecimal(fines));
        LoanStore store = (loan, copies) -> {
            assertThat(copies).isEqualTo(2);
            return copyLeft && saved.add(loan);
        };
        DueDates dueDates = new DueDates(List.of(new ChildPeriod(), new AdultPeriod(), new StaffPeriod()));
        // 23:30 on 4 January in UTC is already the 5th in Manila.
        Clock clock = Clock.fixed(Instant.parse("2027-01-04T23:30:00Z"), ZoneId.of("Asia/Manila"));
        return new BorrowBook(catalog, standing, dueDates, store, new ReceiptMaker(), clock)
                .borrowBook(new BorrowBook.Request(memberId, bookId, ReceiptForm.MESSAGE));
    }

    private void refusedBecause(String reason) {
        assertThatThrownBy(() -> borrow(MEMBER, BOOK)).isInstanceOf(LoanRejected.MayNotBorrow.class).hasMessageContaining(reason);
        assertThat(saved).isEmpty();
    }

    @Test
    void savesTheLoanFromTheLibrarysOwnToday() {
        BorrowBook.Result result = borrow(MEMBER, BOOK);
        assertThat(saved).containsExactly(result.loan());
        assertThat(result.loan().borrowedOn()).isEqualTo(LocalDate.of(2027, 1, 5));
        assertThat(result.loan().dueOn()).isEqualTo(LocalDate.of(2027, 1, 26));
        assertThat(result.receipt()).isEqualTo("Please return \"Emma\" by 26 January 2027.");
    }

    @Test
    void refusesAnUnknownBook() {
        assertThatThrownBy(() -> borrow(MEMBER, UUID.randomUUID())).isInstanceOf(LoanRejected.UnknownBook.class);
    }

    @Test
    void refusesAnUnknownMember() {
        assertThatThrownBy(() -> borrow(UUID.randomUUID(), BOOK)).isInstanceOf(LoanRejected.UnknownMember.class);
    }

    @Test
    void savesNothingWhenCatalogDoesNotAnswer() {
        catalog = id -> { throw new BookCatalog.CatalogUnavailable("too slow", null); };
        assertThatThrownBy(() -> borrow(MEMBER, BOOK)).isInstanceOf(BookCatalog.CatalogUnavailable.class);
        assertThat(saved).isEmpty();
    }

    @Test
    void refusesABlockedMember() {
        member = new Member(MEMBER, MemberType.ADULT, true);
        refusedBecause("blocked");
    }

    @Test
    void allowsAFifthBookButNotASixth() {
        booksOut = 4;
        borrow(MEMBER, BOOK);
        saved.clear();
        booksOut = 5;
        refusedBecause("5 books");
    }

    @Test
    void allowsTenInFinesButNotMore() {
        fines = "10.0";
        borrow(MEMBER, BOOK);
        saved.clear();
        fines = "10.01";
        refusedBecause("10.00 in unpaid fines");
    }

    @Test
    void givesTheFirstOfSeveralReasons() {
        booksOut = 5;
        fines = "99";
        refusedBecause("5 books");
        member = new Member(MEMBER, MemberType.ADULT, true);
        refusedBecause("blocked");
    }

    @Test
    void refusesWhenEveryCopyIsOut() {
        copyLeft = false;
        assertThatThrownBy(() -> borrow(MEMBER, BOOK)).isInstanceOf(LoanRejected.NoCopyLeft.class);
    }
}

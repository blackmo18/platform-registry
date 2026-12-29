package com.example.loans.application;

import com.example.loans.application.port.BookCatalog;
import com.example.loans.application.port.LoanStore;
import com.example.loans.domain.Book;
import com.example.loans.domain.DueDates;
import com.example.loans.domain.Loan;
import com.example.loans.domain.Member;
import com.example.loans.domain.ReceiptForm;
import com.example.loans.domain.ReceiptMaker;
import java.time.Clock;
import java.time.LocalDate;
import java.util.UUID;

public class BorrowBook {

    public record Request(UUID memberId, UUID bookId, ReceiptForm receipt) {}

    public record Result(Loan loan, String receipt) {}

    private final BookCatalog catalog;
    private final MemberStanding standing;
    private final DueDates dueDates;
    private final LoanStore loans;
    private final ReceiptMaker receipts;
    private final Clock clock;

    public BorrowBook(BookCatalog catalog, MemberStanding standing, DueDates dueDates, LoanStore loans, ReceiptMaker receipts, Clock clock) {
        this.catalog = catalog;
        this.standing = standing;
        this.dueDates = dueDates;
        this.loans = loans;
        this.receipts = receipts;
        this.clock = clock;
    }

    public Result borrowBook(Request request) {
        Book book = catalog.find(request.bookId()).orElseThrow(LoanRejected.UnknownBook::new);
        Member member = standing.require(request.memberId());

        LocalDate today = LocalDate.now(clock);
        Loan loan = new Loan(UUID.randomUUID(), member.id(), book.id(), today, dueDates.dueOn(member.type(), today));
        if (!loans.saveIfCopyLeft(loan, book.copies())) throw new LoanRejected.NoCopyLeft();

        return new Result(loan, receipts.make(request.receipt(), book, loan).text());
    }
}

package com.example.loans.adapters.db;

import com.example.loans.application.port.LoanStore;
import com.example.loans.application.port.OpenLoans;
import com.example.loans.domain.Loan;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

@Repository
class JdbcLoans implements LoanStore, OpenLoans {

    private final JdbcClient db;

    JdbcLoans(JdbcClient db) {
        this.db = db;
    }

    @Override
    public int countOf(UUID memberId) {
        return db.sql("SELECT count(*) FROM loans WHERE member_id = :id AND returned_on IS NULL")
                .param("id", memberId).query(Integer.class).single();
    }

    @Override
    @Transactional
    public boolean saveIfCopyLeft(Loan loan, int copies) {
        // The row is there only to be locked: a second loan of this book waits here until this one commits.
        db.sql("INSERT INTO book_locks (book_id) VALUES (:book) ON CONFLICT DO NOTHING").param("book", loan.bookId()).update();
        db.sql("SELECT book_id FROM book_locks WHERE book_id = :book FOR UPDATE").param("book", loan.bookId()).query(UUID.class).single();

        int out = db.sql("SELECT count(*) FROM loans WHERE book_id = :book AND returned_on IS NULL")
                .param("book", loan.bookId()).query(Integer.class).single();
        if (out >= copies) return false;

        db.sql("INSERT INTO loans (id, member_id, book_id, borrowed_on, due_on) VALUES (:id, :member, :book, :borrowedOn, :dueOn)")
                .param("id", loan.id()).param("member", loan.memberId()).param("book", loan.bookId())
                .param("borrowedOn", loan.borrowedOn()).param("dueOn", loan.dueOn()).update();
        return true;
    }
}

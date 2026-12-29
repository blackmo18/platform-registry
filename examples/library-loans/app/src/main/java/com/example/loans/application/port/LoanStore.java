package com.example.loans.application.port;

import com.example.loans.domain.Loan;

public interface LoanStore {

    /**
     * Saves the loan if fewer than {@code copies} of its book are out. Counting and saving happen together, one loan
     * per book at a time.
     *
     * @return false if every copy is out; then nothing is saved
     */
    boolean saveIfCopyLeft(Loan loan, int copies);
}

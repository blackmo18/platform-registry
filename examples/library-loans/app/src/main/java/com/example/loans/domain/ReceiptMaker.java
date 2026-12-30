package com.example.loans.domain;

/** The only code that knows which kinds of receipt there are. */
public final class ReceiptMaker {

    public Receipt make(ReceiptForm form, Book book, Loan loan) {
        return switch (form) {
            case SLIP -> new SlipReceipt(book, loan);
            case MESSAGE -> new MessageReceipt(book, loan);
        };
    }
}

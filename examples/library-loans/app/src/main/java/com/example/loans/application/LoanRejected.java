package com.example.loans.application;

/** A request that can't become a loan. The message is meant for the caller. */
public abstract sealed class LoanRejected extends RuntimeException {

    private LoanRejected(String message) {
        super(message);
    }

    public static final class UnknownBook extends LoanRejected {
        public UnknownBook() {
            super("There is no book with this id.");
        }
    }

    public static final class UnknownMember extends LoanRejected {
        public UnknownMember() {
            super("There is no member with this id.");
        }
    }

    public static final class MayNotBorrow extends LoanRejected {
        public MayNotBorrow(String reason) {
            super(reason);
        }
    }

    public static final class NoCopyLeft extends LoanRejected {
        public NoCopyLeft() {
            super("Every copy of this book is out.");
        }
    }
}

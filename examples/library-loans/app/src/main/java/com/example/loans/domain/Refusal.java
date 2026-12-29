package com.example.loans.domain;

/** Why a member may not borrow. */
public enum Refusal {
    BLOCKED("This member is blocked."),
    TOO_MANY_BOOKS("This member already has " + Member.MAX_BOOKS + " books out."),
    UNPAID_FINES("This member has more than " + Member.MAX_FINES + " in unpaid fines.");

    private final String reason;

    Refusal(String reason) {
        this.reason = reason;
    }

    public String reason() {
        return reason;
    }
}

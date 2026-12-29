package com.example.loans.adapters.web;

import com.example.loans.domain.ReceiptForm;
import com.fasterxml.jackson.annotation.JsonProperty;
import jakarta.validation.constraints.NotNull;
import java.util.UUID;

record LoanRequest(@NotNull UUID memberId, @NotNull UUID bookId, @NotNull Form receipt) {

    enum Form {
        @JsonProperty("slip") SLIP(ReceiptForm.SLIP),
        @JsonProperty("message") MESSAGE(ReceiptForm.MESSAGE);

        final ReceiptForm form;

        Form(ReceiptForm form) {
            this.form = form;
        }
    }
}

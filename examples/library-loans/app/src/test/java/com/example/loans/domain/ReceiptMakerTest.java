package com.example.loans.domain;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.LocalDate;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;

class ReceiptMakerTest {

    private final ReceiptMaker maker = new ReceiptMaker();

    private String text(ReceiptForm form, String title) {
        Book book = new Book(UUID.randomUUID(), title, 1);
        return maker.make(form, book, new Loan(UUID.randomUUID(), UUID.randomUUID(), book.id(), LocalDate.of(2027, 1, 4), LocalDate.of(2027, 1, 25))).text();
    }

    @ParameterizedTest
    @EnumSource
    void everyFormNamesTheBook(ReceiptForm form) {
        assertThat(text(form, "Emma")).contains("Emma");
    }

    @Test
    void aSlipIsThreeShortLines() {
        assertThat(text(ReceiptForm.SLIP, "Emma")).isEqualTo("LIBRARY LOAN\nEmma\nReturn by 2027-01-25");
    }

    @Test
    void aSlipWrapsALongTitle() {
        String slip = text(ReceiptForm.SLIP, "The Strange Case of Dr Jekyll and Mr Hyde Llanfairpwllgwyngyllgogerychwyrndrobwllllantysiliogogogoch");
        assertThat(slip.lines()).allSatisfy(line -> assertThat(line.length()).isBetween(1, 32));
        assertThat(slip).contains("The Strange Case of Dr Jekyll\nand Mr Hyde\n");
    }

    @Test
    void aMessageIsOneSentence() {
        assertThat(text(ReceiptForm.MESSAGE, "Emma")).isEqualTo("Please return \"Emma\" by 25 January 2027.");
    }
}

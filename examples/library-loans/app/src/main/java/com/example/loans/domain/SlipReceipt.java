package com.example.loans.domain;

import java.util.ArrayList;
import java.util.List;

/** For the desk printer: at most 32 characters a line. */
record SlipReceipt(Book book, Loan loan) implements Receipt {

    private static final int WIDTH = 32;

    @Override
    public String text() {
        List<String> lines = new ArrayList<>();
        lines.add("LIBRARY LOAN");
        lines.addAll(wrap(book.title()));
        lines.add("Return by " + loan.dueOn());
        return String.join("\n", lines);
    }

    private static List<String> wrap(String text) {
        List<String> lines = new ArrayList<>();
        String line = "";
        for (String word : text.strip().split("\\s+")) {
            if (!line.isEmpty() && line.length() + 1 + word.length() > WIDTH) {
                lines.add(line);
                line = "";
            }
            line = line.isEmpty() ? word : line + " " + word;
            while (line.length() > WIDTH) { // one word that is longer than a line
                lines.add(line.substring(0, WIDTH));
                line = line.substring(WIDTH);
            }
        }
        if (!line.isEmpty()) lines.add(line);
        return lines;
    }
}

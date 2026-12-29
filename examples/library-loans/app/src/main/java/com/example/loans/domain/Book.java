package com.example.loans.domain;

import java.util.UUID;

/** What lending needs to know about a book: how many copies the library has, not how many are in. */
public record Book(UUID id, String title, int copies) {}

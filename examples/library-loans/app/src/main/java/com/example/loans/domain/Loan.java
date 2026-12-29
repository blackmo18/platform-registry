package com.example.loans.domain;

import java.time.LocalDate;
import java.util.UUID;

public record Loan(UUID id, UUID memberId, UUID bookId, LocalDate borrowedOn, LocalDate dueOn) {}

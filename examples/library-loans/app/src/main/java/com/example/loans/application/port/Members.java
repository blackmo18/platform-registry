package com.example.loans.application.port;

import com.example.loans.domain.Member;
import java.util.Optional;
import java.util.UUID;

public interface Members {

    Optional<Member> find(UUID memberId);
}

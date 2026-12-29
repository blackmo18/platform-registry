package com.example.loans.adapters.db;

import com.example.loans.application.port.Members;
import com.example.loans.domain.Member;
import com.example.loans.domain.MemberType;
import java.util.Locale;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

@Repository
class JdbcMembers implements Members {

    private final JdbcClient db;

    JdbcMembers(JdbcClient db) {
        this.db = db;
    }

    @Override
    public Optional<Member> find(UUID memberId) {
        return db.sql("SELECT id, type, blocked FROM members WHERE id = :id")
                .param("id", memberId)
                .query((row, n) -> new Member(row.getObject("id", UUID.class),
                        MemberType.valueOf(row.getString("type").toUpperCase(Locale.ROOT)), row.getBoolean("blocked")))
                .optional();
    }
}

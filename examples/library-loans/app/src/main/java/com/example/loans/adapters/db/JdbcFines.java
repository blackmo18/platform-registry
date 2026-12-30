package com.example.loans.adapters.db;

import com.example.loans.application.port.Fines;
import java.math.BigDecimal;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

@Repository
class JdbcFines implements Fines {

    private final JdbcClient db;

    JdbcFines(JdbcClient db) {
        this.db = db;
    }

    @Override
    public BigDecimal unpaidOf(UUID memberId) {
        return db.sql("SELECT coalesce(sum(amount), 0) FROM fines WHERE member_id = :id AND paid = false")
                .param("id", memberId).query(BigDecimal.class).single();
    }
}

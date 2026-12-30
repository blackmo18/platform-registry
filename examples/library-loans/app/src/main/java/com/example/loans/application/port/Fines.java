package com.example.loans.application.port;

import java.math.BigDecimal;
import java.util.UUID;

public interface Fines {

    /** Zero if there are none. */
    BigDecimal unpaidOf(UUID memberId);
}

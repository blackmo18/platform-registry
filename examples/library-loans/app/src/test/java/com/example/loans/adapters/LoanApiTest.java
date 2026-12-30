package com.example.loans.adapters;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.example.loans.application.port.LoanStore;
import com.example.loans.domain.Loan;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

/** The whole app: HTTP in, a real database and a server that answers like Catalog. */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class LoanApiTest {

    private static final CatalogStub CATALOG = new CatalogStub();

    @DynamicPropertySource
    static void catalog(DynamicPropertyRegistry properties) {
        properties.add("loans.catalog-url", CATALOG::url);
        properties.add("loans.catalog-timeout", () -> "1s");
    }

    @AfterAll
    static void stop() {
        CATALOG.close();
    }

    @Autowired MockMvc http;
    @Autowired JdbcClient db;
    @Autowired LoanStore loans;
    private final UUID book = UUID.randomUUID();

    @BeforeEach
    void theBookExists() {
        CATALOG.hasBook(book, "Emma", 1);
        CATALOG.delayMs = 0;
    }

    private UUID member(String type, boolean blocked) {
        UUID id = UUID.randomUUID();
        db.sql("INSERT INTO members (id, name, type, blocked) VALUES (?, 'Ada', ?, ?)").params(id, type, blocked).update();
        return id;
    }

    private ResultActions borrow(Object member, Object book, String receipt) throws Exception {
        return http.perform(post("/loans").contentType(MediaType.APPLICATION_JSON)
                .content("{\"memberId\":\"%s\",\"bookId\":\"%s\",\"receipt\":\"%s\"}".formatted(member, book, receipt)));
    }

    private int loansOf(UUID book) {
        return db.sql("SELECT count(*) FROM loans WHERE book_id = ?").param(book).query(Integer.class).single();
    }

    @Test
    void lendsABook() throws Exception {
        UUID member = member("child", false);
        LocalDate today = LocalDate.now(java.time.ZoneOffset.UTC);
        borrow(member, book, "slip").andExpect(status().isCreated())
                .andExpect(jsonPath("$.memberId").value(member.toString()))
                .andExpect(jsonPath("$.bookId").value(book.toString()))
                .andExpect(jsonPath("$.borrowedOn").value(today.toString()))
                .andExpect(jsonPath("$.dueOn").value(today.plusDays(14).toString()))
                .andExpect(jsonPath("$.receipt").value("LIBRARY LOAN\nEmma\nReturn by " + today.plusDays(14)));
        assertThat(loansOf(book)).isEqualTo(1);
    }

    @Test
    void refusesTheSecondLoanOfTheOnlyCopyUntilItIsBack() throws Exception {
        borrow(member("adult", false), book, "message").andExpect(status().isCreated());
        borrow(member("adult", false), book, "message").andExpect(status().isConflict()).andExpect(jsonPath("$.detail", containsString("Every copy")));
        db.sql("UPDATE loans SET returned_on = borrowed_on WHERE book_id = ?").param(book).update();
        borrow(member("staff", false), book, "message").andExpect(status().isCreated());
    }

    @Test
    void refusesABlockedMemberWithTheReason() throws Exception {
        borrow(member("adult", true), book, "slip").andExpect(status().isConflict()).andExpect(jsonPath("$.detail", containsString("blocked")));
        assertThat(loansOf(book)).isZero();
    }

    @Test
    void countsOnlyUnpaidFines() throws Exception {
        UUID member = member("adult", false);
        fine(member, "50.00", true);
        fine(member, "10.00", false);
        borrow(member, book, "slip").andExpect(status().isCreated());
        fine(member, "0.01", false);
        borrow(member, book, "slip").andExpect(status().isConflict()).andExpect(jsonPath("$.detail", containsString("fines")));
    }

    private void fine(UUID member, String amount, boolean paid) {
        db.sql("INSERT INTO fines (id, member_id, amount, paid) VALUES (?, ?, ?, ?)").params(UUID.randomUUID(), member, new BigDecimal(amount), paid).update();
    }

    @Test
    void countsOnlyBooksThatAreStillOut() throws Exception {
        UUID member = member("adult", false);
        for (int i = 0; i < 5; i++) loans.saveIfCopyLeft(new Loan(UUID.randomUUID(), member, UUID.randomUUID(), LocalDate.now(), LocalDate.now()), 1);
        borrow(member, book, "slip").andExpect(status().isConflict()).andExpect(jsonPath("$.detail", containsString("5 books")));
        db.sql("UPDATE loans SET returned_on = borrowed_on WHERE member_id = ?").param(member).update();
        borrow(member, book, "slip").andExpect(status().isCreated());
    }

    @Test
    void anUnknownMemberOrBookIs422() throws Exception {
        borrow(UUID.randomUUID(), book, "slip").andExpect(status().isUnprocessableEntity()).andExpect(jsonPath("$.detail", containsString("member")));
        CATALOG.status = 404;
        borrow(member("adult", false), book, "slip").andExpect(status().isUnprocessableEntity()).andExpect(jsonPath("$.detail", containsString("book")));
    }

    @Test
    void aSlowCatalogIs503AndSavesNothing() throws Exception {
        CATALOG.delayMs = 2500;
        borrow(member("adult", false), book, "slip").andExpect(status().isServiceUnavailable());
        assertThat(loansOf(book)).isZero();
    }

    @ParameterizedTest
    @ValueSource(strings = {
        "{}",
        "{\"bookId\":\"6a1f1c5e-0000-4000-8000-000000000001\",\"receipt\":\"slip\"}",
        "{\"memberId\":\"x\",\"bookId\":\"6a1f1c5e-0000-4000-8000-000000000001\",\"receipt\":\"slip\"}",
        "{\"memberId\":\"6a1f1c5e-0000-4000-8000-000000000001\",\"bookId\":\"6a1f1c5e-0000-4000-8000-000000000001\"}",
        "{\"memberId\":\"6a1f1c5e-0000-4000-8000-000000000001\",\"bookId\":\"6a1f1c5e-0000-4000-8000-000000000001\",\"receipt\":\"email\"}",
        "{\"memberId\":\"6a1f1c5e-0000-4000-8000-000000000001\",\"bookId\":\"6a1f1c5e-0000-4000-8000-000000000001\",\"receipt\":0}",
        "not json",
    })
    void aRequestThatIsNotValidIs400(String body) throws Exception {
        http.perform(post("/loans").contentType(MediaType.APPLICATION_JSON).content(body)).andExpect(status().isBadRequest());
    }

    /** Eight requests at the same moment for the last two copies. */
    @Test
    void neverLendsMoreCopiesThanThereAre() throws Exception {
        int requests = 8;
        CyclicBarrier together = new CyclicBarrier(requests);
        ExecutorService threads = Executors.newFixedThreadPool(requests);
        try {
            for (int round = 0; round < 10; round++) {
                UUID wanted = UUID.randomUUID();
                List<Callable<Boolean>> all = java.util.stream.IntStream.range(0, requests).<Callable<Boolean>>mapToObj(i -> {
                    UUID member = member("adult", false);
                    return () -> {
                        together.await();
                        return loans.saveIfCopyLeft(new Loan(UUID.randomUUID(), member, wanted, LocalDate.now(), LocalDate.now()), 2);
                    };
                }).toList();
                int lent = 0;
                for (Future<Boolean> f : threads.invokeAll(all)) if (f.get()) lent++;
                assertThat(lent).isEqualTo(2);
                assertThat(loansOf(wanted)).isEqualTo(2);
            }
        } finally {
            threads.shutdownNow();
        }
    }
}

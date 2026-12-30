package com.example.loans.adapters.config;

import com.example.loans.adapters.catalog.CatalogClient;
import com.example.loans.application.BorrowBook;
import com.example.loans.application.MemberStanding;
import com.example.loans.application.port.BookCatalog;
import com.example.loans.application.port.Fines;
import com.example.loans.application.port.LoanStore;
import com.example.loans.application.port.Members;
import com.example.loans.application.port.OpenLoans;
import com.example.loans.domain.AdultPeriod;
import com.example.loans.domain.ChildPeriod;
import com.example.loans.domain.DueDates;
import com.example.loans.domain.ReceiptMaker;
import com.example.loans.domain.StaffPeriod;
import java.net.http.HttpClient;
import java.time.Clock;
import java.time.Duration;
import java.time.ZoneId;
import java.util.List;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.web.client.RestClient;

/** The wiring: the only place that names the parts behind each interface. */
@Configuration
class LoansConfig {

    @Bean
    BorrowBook borrowBook(BookCatalog catalog, Members members, OpenLoans openLoans, Fines fines, LoanStore loans, Clock clock) {
        DueDates dueDates = new DueDates(List.of(new ChildPeriod(), new AdultPeriod(), new StaffPeriod()));
        return new BorrowBook(catalog, new MemberStanding(members, openLoans, fines), dueDates, loans, new ReceiptMaker(), clock);
    }

    @Bean
    BookCatalog bookCatalog(RestClient.Builder builder, @Value("${loans.catalog-url}") String url, @Value("${loans.catalog-timeout}") Duration timeout) {
        JdkClientHttpRequestFactory http = new JdkClientHttpRequestFactory(HttpClient.newBuilder().connectTimeout(timeout).build());
        http.setReadTimeout(timeout);
        return new CatalogClient(builder.baseUrl(url).requestFactory(http).build());
    }

    @Bean
    Clock clock(@Value("${loans.time-zone}") ZoneId zone) {
        return Clock.system(zone);
    }
}

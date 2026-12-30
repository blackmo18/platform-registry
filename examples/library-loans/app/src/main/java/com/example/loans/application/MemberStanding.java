package com.example.loans.application;

import com.example.loans.application.port.Fines;
import com.example.loans.application.port.Members;
import com.example.loans.application.port.OpenLoans;
import com.example.loans.domain.Member;
import java.util.UUID;

/** One question in front of three reads: may this member borrow now? */
public class MemberStanding {

    private final Members members;
    private final OpenLoans openLoans;
    private final Fines fines;

    public MemberStanding(Members members, OpenLoans openLoans, Fines fines) {
        this.members = members;
        this.openLoans = openLoans;
        this.fines = fines;
    }

    /** The member, who may borrow. Otherwise throws the reason. */
    public Member require(UUID memberId) {
        Member member = members.find(memberId).orElseThrow(LoanRejected.UnknownMember::new);
        member.refusal(openLoans.countOf(memberId), fines.unpaidOf(memberId)).ifPresent(refusal -> {
            throw new LoanRejected.MayNotBorrow(refusal.reason());
        });
        return member;
    }
}

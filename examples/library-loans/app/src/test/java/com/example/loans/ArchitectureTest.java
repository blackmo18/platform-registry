package com.example.loans;

import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.noClasses;

import com.tngtech.archunit.core.domain.JavaClasses;
import com.tngtech.archunit.core.importer.ClassFileImporter;
import com.tngtech.archunit.core.importer.ImportOption;
import org.junit.jupiter.api.Test;

/** The style of the design, ports and adapters, checked on the compiled classes. */
class ArchitectureTest {

    private final JavaClasses app = new ClassFileImporter().withImportOption(new ImportOption.DoNotIncludeTests()).importPackages("com.example.loans");

    @Test
    void theDomainKnowsNoOtherLayer() {
        noClasses().that().resideInAPackage("..loans.domain..").should().dependOnClassesThat().resideInAnyPackage("..loans.application..", "..loans.adapters..").check(app);
    }

    @Test
    void theApplicationKnowsNoAdapter() {
        noClasses().that().resideInAPackage("..loans.application..").should().dependOnClassesThat().resideInAPackage("..loans.adapters..").check(app);
    }

    @Test
    void theRulesDoNotKnowSpring() {
        noClasses().that().resideInAnyPackage("..loans.domain..", "..loans.application..").should().dependOnClassesThat().resideInAPackage("org.springframework..").check(app);
    }
}

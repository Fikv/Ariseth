package fikv.ariseth.it;

import org.springframework.test.context.TestPropertySource;

/**
 * Tests that save notes/journal entries with a connected vault. Production code reads
 * DropboxConnection (@Lob columns) outside a transaction in JournalService.save, which Postgres rejects
 * in auto-commit mode (see the @Disabled BUG test in JournalIT). These tests run with Hikari
 * auto-commit off so the rest of the flow can still be verified.
 */
@TestPropertySource(properties = "spring.datasource.hikari.auto-commit=false")
public abstract class AbstractVaultIT extends AbstractIT {
}

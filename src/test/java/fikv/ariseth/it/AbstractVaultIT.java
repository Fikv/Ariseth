package fikv.ariseth.it;

/**
 * Tests that save notes/journal entries with a connected vault. They run with the default Hikari
 * auto-commit setting, so they also prove that @Lob columns (DropboxConnection, Note) are only read
 * inside transactions.
 */
public abstract class AbstractVaultIT extends AbstractIT {
}

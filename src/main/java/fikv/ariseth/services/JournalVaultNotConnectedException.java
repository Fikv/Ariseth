package fikv.ariseth.services;

/** the user has no Dropbox vault connected, so journal entries cannot be written */
public class JournalVaultNotConnectedException extends RuntimeException {

	public JournalVaultNotConnectedException() {
		super("vault_not_connected");
	}
}

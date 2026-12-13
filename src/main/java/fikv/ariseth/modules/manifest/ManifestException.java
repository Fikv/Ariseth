package fikv.ariseth.modules.manifest;

/** An invalid or unreadable module.yaml. The message is a specific, operator-facing reason. */
public class ManifestException extends RuntimeException {

	public ManifestException(String message) {
		super(message);
	}
}

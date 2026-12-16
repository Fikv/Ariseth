package fikv.ariseth.modules.license;

/** A license that is unreadable or fails verification. The message is a specific, operator-facing reason. */
public class LicenseException extends RuntimeException {

	public LicenseException(String message) {
		super(message);
	}

	public LicenseException(String message, Throwable cause) {
		super(message, cause);
	}
}

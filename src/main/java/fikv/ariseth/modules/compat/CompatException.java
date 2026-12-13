package fikv.ariseth.modules.compat;

/** A malformed version/range, or an incompatible core version. The message is shown to operators. */
public class CompatException extends RuntimeException {

	public CompatException(String message) {
		super(message);
	}
}

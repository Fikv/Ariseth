package fikv.ariseth.services;

/** PUT /notes/{id}: the file changed in Dropbox since baseRev; carries the remote version for the editor */
public class NoteConflictException extends RuntimeException {

	private final String remoteBody;
	private final String remoteRev;

	public NoteConflictException(String message, String remoteBody, String remoteRev) {
		super(message);
		this.remoteBody = remoteBody;
		this.remoteRev = remoteRev;
	}

	public String getRemoteBody() {
		return remoteBody;
	}

	public String getRemoteRev() {
		return remoteRev;
	}
}

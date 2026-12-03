package fikv.ariseth.dtos;

/** HTTP 409 body of PUT /notes/{id} when the file changed in Dropbox since baseRev */
public record NoteConflictResponse(String message, String remoteBody, String remoteRev) {}

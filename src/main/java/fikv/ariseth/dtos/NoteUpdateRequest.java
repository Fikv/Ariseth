package fikv.ariseth.dtos;

/** baseRev = Dropbox rev the editor started from (NoteDetail.dropboxRev) */
public record NoteUpdateRequest(String body, String baseRev) {}

package fikv.ariseth.dtos;

/** folder = full stored path (e.g. /DropsyncFiles/V1), blank = vault root; name without .md */
public record NoteCreateRequest(String folder, String name, String body) {}

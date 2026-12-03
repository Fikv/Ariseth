package fikv.ariseth.dtos;

/**
 * A note attached to a task or a day. id is null (and missing true) when the linked path
 * no longer exists among the synced notes; auto = daily note matched by its file name.
 */
public record LinkedNoteResponse(
		Long id,
		String path,
		String title,
		boolean auto,
		boolean missing
) {}

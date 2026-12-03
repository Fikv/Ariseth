package fikv.ariseth.dtos;

import java.time.LocalDateTime;

public record NoteDetailResponse(
		Long id,
		String path,
		String title,
		String body,
		String tags,
		LocalDateTime dropboxModified,
		LocalDateTime createdTimestamp,
		LocalDateTime updatedTimestamp,
		String dropboxRev
) {}

package fikv.ariseth.dtos;

import java.time.LocalDateTime;

public record NoteSummaryResponse(
		Long id,
		String path,
		String title,
		String tags,
		LocalDateTime dropboxModified,
		LocalDateTime updatedTimestamp
) {}

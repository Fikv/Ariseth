package fikv.ariseth.dtos;

import java.util.List;

public record NoteTreeResponse(
		String root,
		String folder,
		List<NoteFolderResponse> folders,
		List<NoteSummaryResponse> notes
) {}

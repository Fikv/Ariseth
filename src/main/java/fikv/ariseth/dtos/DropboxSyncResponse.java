package fikv.ariseth.dtos;

public record DropboxSyncResponse(
		int upserted,
		int skipped,
		long noteCount,
		String message
) {}

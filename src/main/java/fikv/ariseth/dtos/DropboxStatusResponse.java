package fikv.ariseth.dtos;

import java.time.LocalDateTime;

public record DropboxStatusResponse(
		boolean configured,
		boolean connected,
		String rootPath,
		String accountId,
		LocalDateTime connectedAt,
		LocalDateTime lastSyncAt,
		String lastSyncError,
		long noteCount,
		boolean canWrite
) {}

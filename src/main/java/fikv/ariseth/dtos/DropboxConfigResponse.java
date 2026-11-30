package fikv.ariseth.dtos;

public record DropboxConfigResponse(
		boolean configured,
		String appKey,
		boolean hasSecret,
		String rootPath,
		String redirectUri,
		String source
) {}

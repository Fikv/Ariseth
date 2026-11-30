package fikv.ariseth.dtos;

public record DropboxConfigRequest(
		String appKey,
		String appSecret,
		String rootPath,
		String redirectUri
) {}

package fikv.ariseth.dtos;

public record NoteFolderResponse(
		String name,
		String path,
		long noteCount
) {}

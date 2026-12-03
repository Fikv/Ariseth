package fikv.ariseth.dtos;

public record TaskCategoryResponse(
		Long id,
		String name,
		String color,
		String icon,
		int sortOrder,
		long taskCount
) {}

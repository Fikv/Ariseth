package fikv.ariseth.dtos;

/** POST: name + color required; PUT: null fields stay unchanged */
public record TaskCategoryRequest(
		String name,
		String color,
		String icon,
		Integer sortOrder
) {}

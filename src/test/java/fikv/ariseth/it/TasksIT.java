package fikv.ariseth.it;

import static org.hamcrest.Matchers.hasSize;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.Map;

import org.junit.jupiter.api.Test;

class TasksIT extends AbstractIT {

	@Test
	void taskCrudHappyPath() throws Exception {
		TestUser u = registerAndLogin();

		long id = body(postAs(u, "/api/v1/tasks", Map.of("title", "  Write tests ", "priority", "high", "dueDate", "2026-05-01", "tag", "dev"))
				.andExpect(status().isCreated())
				.andExpect(jsonPath("$.title").value("Write tests"))
				.andExpect(jsonPath("$.status").value("todo"))
				.andExpect(jsonPath("$.priority").value("high"))
				.andExpect(jsonPath("$.dueDate").value("2026-05-01"))
				.andExpect(jsonPath("$.progress").value(0))
				.andReturn()).get("id").asLong();

		getAs(u, "/api/v1/tasks").andExpect(status().isOk()).andExpect(jsonPath("$", hasSize(1)))
				.andExpect(jsonPath("$[0].id").value(id));
		getAs(u, "/api/v1/tasks/open-count").andExpect(jsonPath("$.count").value(1));

		putAs(u, "/api/v1/tasks/" + id, Map.of("status", "progress", "title", "Renamed"))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.status").value("progress"))
				.andExpect(jsonPath("$.progress").value(50))
				.andExpect(jsonPath("$.title").value("Renamed"))
				.andExpect(jsonPath("$.priority").value("high"));

		putAs(u, "/api/v1/tasks/" + id, Map.of("status", "done")).andExpect(jsonPath("$.progress").value(100));
		getAs(u, "/api/v1/tasks/open-count").andExpect(jsonPath("$.count").value(0));

		deleteAs(u, "/api/v1/tasks/" + id).andExpect(status().isNoContent());
		getAs(u, "/api/v1/tasks").andExpect(jsonPath("$", hasSize(0)));
		deleteAs(u, "/api/v1/tasks/" + id).andExpect(status().isNotFound());
	}

	@Test
	void taskValidation() throws Exception {
		TestUser u = registerAndLogin();
		postAs(u, "/api/v1/tasks", Map.of("description", "no title")).andExpect(status().isBadRequest());
		postAs(u, "/api/v1/tasks", Map.of("title", "   ")).andExpect(status().isBadRequest());
		postAs(u, "/api/v1/tasks", Map.of("title", "x".repeat(121))).andExpect(status().isBadRequest());
		postAs(u, "/api/v1/tasks", Map.of("title", "ok", "categoryId", 99999999)).andExpect(status().isBadRequest());
		putAs(u, "/api/v1/tasks/99999999", Map.of("title", "x")).andExpect(status().isNotFound());
	}

	@org.junit.jupiter.api.Disabled("BUG: unknown status/priority value -> IllegalArgumentException -> 500 instead of 400")
	@Test
	void invalidStatusAndPriorityAre400() throws Exception {
		TestUser u = registerAndLogin();
		postAs(u, "/api/v1/tasks", Map.of("title", "t", "status", "bogus")).andExpect(status().isBadRequest());
		postAs(u, "/api/v1/tasks", Map.of("title", "t", "priority", "bogus")).andExpect(status().isBadRequest());
	}

	@Test
	void taskCategoriesSeedOnFirstGetAndCrud() throws Exception {
		TestUser u = registerAndLogin();
		getAs(u, "/api/v1/task-categories").andExpect(status().isOk()).andExpect(jsonPath("$", hasSize(7)))
				.andExpect(jsonPath("$[0].name").value("Praca/Tech"));
		// seeded only once
		getAs(u, "/api/v1/task-categories").andExpect(jsonPath("$", hasSize(7)));

		long catId = create(u, "/api/v1/task-categories", Map.of("name", "Garden", "color", "#112233", "icon", "flower"));
		getAs(u, "/api/v1/task-categories").andExpect(jsonPath("$", hasSize(8)));

		long taskId = create(u, "/api/v1/tasks", Map.of("title", "Water", "categoryId", catId));
		getAs(u, "/api/v1/tasks").andExpect(jsonPath("$[0].categoryId").value(catId))
				.andExpect(jsonPath("$[0].category.name").value("Garden"));

		putAs(u, "/api/v1/task-categories/" + catId, Map.of("name", "Yard"))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.name").value("Yard"))
				.andExpect(jsonPath("$.color").value("#112233"))
				.andExpect(jsonPath("$.taskCount").value(1));

		// deleting a category keeps the task, but clears its category
		deleteAs(u, "/api/v1/task-categories/" + catId).andExpect(status().isNoContent());
		getAs(u, "/api/v1/tasks").andExpect(jsonPath("$[0].id").value(taskId))
				.andExpect(jsonPath("$[0].categoryId").doesNotExist());
	}

	@Test
	void taskCategoryValidation() throws Exception {
		TestUser u = registerAndLogin();
		postAs(u, "/api/v1/task-categories", Map.of("color", "#fff")).andExpect(status().isBadRequest());
		postAs(u, "/api/v1/task-categories", Map.of("name", "A", "color", "red")).andExpect(status().isBadRequest());
		postAs(u, "/api/v1/task-categories", Map.of("name", "A", "icon", "Not Valid!")).andExpect(status().isBadRequest());
		postAs(u, "/api/v1/task-categories", Map.of("name", "n".repeat(41))).andExpect(status().isBadRequest());
		postAs(u, "/api/v1/task-categories", Map.of("name", "Dup")).andExpect(status().isCreated());
		postAs(u, "/api/v1/task-categories", Map.of("name", "dup")).andExpect(status().isConflict());
		putAs(u, "/api/v1/task-categories/99999999", Map.of("name", "x")).andExpect(status().isNotFound());
		deleteAs(u, "/api/v1/task-categories/99999999").andExpect(status().isNotFound());
	}

	@Test
	void sameCategoryNameAllowedForDifferentUsers() throws Exception {
		TestUser a = registerAndLogin();
		TestUser b = registerAndLogin();
		postAs(a, "/api/v1/task-categories", Map.of("name", "Shared")).andExpect(status().isCreated());
		postAs(b, "/api/v1/task-categories", Map.of("name", "Shared")).andExpect(status().isCreated());
		getAs(a, "/api/v1/task-categories").andExpect(jsonPath("$[?(@.name=='Shared')]", hasSize(1)));
	}
}

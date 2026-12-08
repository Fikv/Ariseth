package fikv.ariseth.it;

import static org.hamcrest.Matchers.hasSize;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.Map;

import org.junit.jupiter.api.Test;


/** User B must never see or touch what user A owns. Foreign ids behave like missing ones (404). */
class IsolationIT extends AbstractIT {

	@Test
	void tasks() throws Exception {
		TestUser a = registerAndLogin();
		TestUser b = registerAndLogin();
		long id = create(a, "/api/v1/tasks", Map.of("title", "A secret task"));

		getAs(b, "/api/v1/tasks").andExpect(jsonPath("$", hasSize(0)));
		getAs(b, "/api/v1/tasks/open-count").andExpect(jsonPath("$.count").value(0));
		putAs(b, "/api/v1/tasks/" + id, Map.of("title", "hijacked")).andExpect(status().isNotFound());
		deleteAs(b, "/api/v1/tasks/" + id).andExpect(status().isNotFound());
		getAs(b, "/api/v1/tasks/" + id + "/notes").andExpect(status().isNotFound());
		postAs(b, "/api/v1/tasks/" + id + "/notes", Map.of("noteId", 1)).andExpect(status().isNotFound());

		getAs(a, "/api/v1/tasks").andExpect(jsonPath("$", hasSize(1)))
				.andExpect(jsonPath("$[0].title").value("A secret task"));
	}

	@Test
	void taskCategories() throws Exception {
		TestUser a = registerAndLogin();
		TestUser b = registerAndLogin();
		long cat = create(a, "/api/v1/task-categories", Map.of("name", "A only"));

		getAs(b, "/api/v1/task-categories").andExpect(jsonPath("$[?(@.name=='A only')]", hasSize(0)));
		putAs(b, "/api/v1/task-categories/" + cat, Map.of("name", "hijacked")).andExpect(status().isNotFound());
		deleteAs(b, "/api/v1/task-categories/" + cat).andExpect(status().isNotFound());
		// B cannot attach A's category to its own task
		postAs(b, "/api/v1/tasks", Map.of("title", "t", "categoryId", cat)).andExpect(status().isBadRequest());
		long ownTask = create(b, "/api/v1/tasks", Map.of("title", "t"));
		putAs(b, "/api/v1/tasks/" + ownTask, Map.of("categoryId", cat)).andExpect(status().isBadRequest());

		getAs(a, "/api/v1/task-categories").andExpect(jsonPath("$[?(@.name=='A only')]", hasSize(1)));
	}

	@Test
	void expenseCategories() throws Exception {
		TestUser a = registerAndLogin();
		TestUser b = registerAndLogin();
		long cat = create(a, "/api/v1/expense-categories", Map.of("name", "A only"));

		getAs(b, "/api/v1/expense-categories").andExpect(jsonPath("$[?(@.name=='A only')]", hasSize(0)));
		putAs(b, "/api/v1/expense-categories/" + cat, Map.of("name", "hijacked")).andExpect(status().isNotFound());
		deleteAs(b, "/api/v1/expense-categories/" + cat).andExpect(status().isNotFound());

		getAs(a, "/api/v1/expense-categories").andExpect(jsonPath("$[?(@.name=='A only')]", hasSize(1)));
	}

	@Test
	void transactions() throws Exception {
		TestUser a = registerAndLogin();
		TestUser b = registerAndLogin();
		long cat = create(a, "/api/v1/expense-categories", Map.of("name", "A only"));
		long tx = create(a, "/api/v1/transactions",
				Map.of("type", "expense", "amount", 42, "date", "2026-03-03", "categoryId", cat));
		Map<String, Object> payload = Map.of("type", "expense", "amount", 1, "date", "2026-03-03");

		getAs(b, "/api/v1/transactions").andExpect(jsonPath("$", hasSize(0)));
		getAs(b, "/api/v1/finance/summary?month=2026-03").andExpect(jsonPath("$.spent").value(0.0));
		putAs(b, "/api/v1/transactions/" + tx, payload).andExpect(status().isNotFound());
		deleteAs(b, "/api/v1/transactions/" + tx).andExpect(status().isNotFound());
		// B cannot reference A's category
		postAs(b, "/api/v1/transactions", Map.of("type", "expense", "amount", 1, "date", "2026-03-03", "categoryId", cat))
				.andExpect(status().isNotFound());

		getAs(a, "/api/v1/transactions").andExpect(jsonPath("$", hasSize(1)))
				.andExpect(jsonPath("$[0].amount").value(42.0));
	}
}

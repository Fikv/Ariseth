package fikv.ariseth.controllers;

import java.util.List;

import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import fikv.ariseth.dtos.TaskCategoryRequest;
import fikv.ariseth.dtos.TaskCategoryResponse;
import fikv.ariseth.services.TaskCategoryService;

@RestController
@RequestMapping("api/v1/task-categories")
public class TaskCategoryController {

	private final TaskCategoryService service;

	public TaskCategoryController(TaskCategoryService service) {
		this.service = service;
	}

	@GetMapping
	public List<TaskCategoryResponse> list() {
		return service.listMine();
	}

	@PostMapping
	@ResponseStatus(HttpStatus.CREATED)
	public TaskCategoryResponse create(@RequestBody TaskCategoryRequest body) {
		return service.create(body);
	}

	@PutMapping("/{id}")
	public TaskCategoryResponse update(@PathVariable Long id, @RequestBody TaskCategoryRequest body) {
		return service.update(id, body);
	}

	@DeleteMapping("/{id}")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	public void delete(@PathVariable Long id) {
		service.delete(id);
	}
}

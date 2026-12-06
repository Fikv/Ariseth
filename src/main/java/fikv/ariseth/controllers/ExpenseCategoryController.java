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

import fikv.ariseth.dtos.ExpenseCategoryRequest;
import fikv.ariseth.dtos.ExpenseCategoryResponse;
import fikv.ariseth.services.ExpenseCategoryService;

@RestController
@RequestMapping("api/v1/expense-categories")
public class ExpenseCategoryController {

	private final ExpenseCategoryService service;

	public ExpenseCategoryController(ExpenseCategoryService service) {
		this.service = service;
	}

	@GetMapping
	public List<ExpenseCategoryResponse> list() {
		return service.listMine();
	}

	@PostMapping
	@ResponseStatus(HttpStatus.CREATED)
	public ExpenseCategoryResponse create(@RequestBody ExpenseCategoryRequest body) {
		return service.create(body);
	}

	@PutMapping("/{id}")
	public ExpenseCategoryResponse update(@PathVariable Long id, @RequestBody ExpenseCategoryRequest body) {
		return service.update(id, body);
	}

	@DeleteMapping("/{id}")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	public void delete(@PathVariable Long id) {
		service.delete(id);
	}
}

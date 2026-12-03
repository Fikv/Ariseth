package fikv.ariseth.controllers;

import java.util.List;
import java.util.Map;

import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import fikv.ariseth.dtos.LinkedNoteResponse;
import fikv.ariseth.dtos.NoteLinkRequest;
import fikv.ariseth.dtos.TaskRequestDTO;
import fikv.ariseth.dtos.TaskResponse;
import fikv.ariseth.services.NoteLinkService;
import fikv.ariseth.services.TaskService;

@RestController
@RequestMapping("api/v1/tasks")
public class TaskController {

	private final TaskService taskService;
	private final NoteLinkService noteLinkService;

	public TaskController(TaskService taskService, NoteLinkService noteLinkService) {
		this.taskService = taskService;
		this.noteLinkService = noteLinkService;
	}

	@GetMapping
	public List<TaskResponse> list() {
		return taskService.listMine();
	}

	@GetMapping("/open-count")
	public Map<String, Long> openCount() {
		return Map.of("count", taskService.countOpenMine());
	}

	@PostMapping
	@ResponseStatus(HttpStatus.CREATED)
	public TaskResponse create(@RequestBody TaskRequestDTO body) {
		return taskService.create(body);
	}

	/** Partial update; categoryId null/absent = keep, <= 0 = clear. */
	@PutMapping("/{id}")
	public TaskResponse update(@PathVariable Long id, @RequestBody TaskRequestDTO body) {
		return taskService.update(id, body);
	}

	@DeleteMapping("/{id}")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	public void delete(@PathVariable Long id) {
		taskService.delete(id);
	}

	@GetMapping("/{id}/notes")
	public List<LinkedNoteResponse> notes(@PathVariable Long id) {
		return noteLinkService.taskNotes(id);
	}

	@PostMapping("/{id}/notes")
	public List<LinkedNoteResponse> linkNote(@PathVariable Long id, @RequestBody NoteLinkRequest body) {
		return noteLinkService.linkToTask(id, body.noteId());
	}

	@DeleteMapping("/{id}/notes")
	public List<LinkedNoteResponse> unlinkNote(@PathVariable Long id, @RequestParam String path) {
		return noteLinkService.unlinkFromTask(id, path);
	}
}

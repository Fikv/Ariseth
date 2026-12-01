package fikv.ariseth.controllers;

import java.util.List;
import java.util.Map;

import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import fikv.ariseth.dtos.NoteDetailResponse;
import fikv.ariseth.dtos.NoteSummaryResponse;
import fikv.ariseth.dtos.NoteTreeResponse;
import fikv.ariseth.services.NoteService;

@RestController
@RequestMapping("api/v1/notes")
public class NoteController {

	private final NoteService noteService;

	public NoteController(NoteService noteService) {
		this.noteService = noteService;
	}

	@GetMapping
	public List<NoteSummaryResponse> list() {
		return noteService.listMine();
	}

	@GetMapping("/tree")
	public NoteTreeResponse tree(@RequestParam(required = false) String folder) {
		return noteService.treeMine(folder);
	}

	@GetMapping("/search")
	public List<NoteSummaryResponse> search(
			@RequestParam String q,
			@RequestParam(defaultValue = "100") int limit
	) {
		return noteService.searchMine(q, limit);
	}

	@GetMapping("/resolve")
	public NoteSummaryResponse resolve(@RequestParam String target) {
		return noteService.resolveMine(target);
	}

	@DeleteMapping
	public Map<String, Long> deleteAll() {
		return Map.of("deleted", noteService.deleteAllMine());
	}

	@GetMapping("/{id:\\d+}")
	public NoteDetailResponse get(@PathVariable Long id) {
		return noteService.getMine(id);
	}
}

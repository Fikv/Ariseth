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

import fikv.ariseth.dtos.NoteCreateRequest;
import fikv.ariseth.dtos.NoteDetailResponse;
import fikv.ariseth.dtos.NoteLinksResponse;
import fikv.ariseth.dtos.NoteSummaryResponse;
import fikv.ariseth.dtos.NoteTreeResponse;
import fikv.ariseth.dtos.NoteUpdateRequest;
import fikv.ariseth.services.NoteEditService;
import fikv.ariseth.services.NoteLinkService;
import fikv.ariseth.services.NoteService;

@RestController
@RequestMapping("api/v1/notes")
public class NoteController {

	private final NoteService noteService;
	private final NoteEditService noteEditService;
	private final NoteLinkService noteLinkService;

	public NoteController(NoteService noteService, NoteEditService noteEditService, NoteLinkService noteLinkService) {
		this.noteService = noteService;
		this.noteEditService = noteEditService;
		this.noteLinkService = noteLinkService;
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

	/** save to Dropbox (update baseRev); 409 {message, remoteBody, remoteRev} on conflict, 403 without write scope */
	@PutMapping("/{id:\\d+}")
	public NoteDetailResponse update(@PathVariable Long id, @RequestBody NoteUpdateRequest body) {
		return noteEditService.update(id, body);
	}

	/** create <folder>/<name>.md in Dropbox (autorename on clash) and store it right away */
	@PostMapping
	@ResponseStatus(HttpStatus.CREATED)
	public NoteDetailResponse create(@RequestBody NoteCreateRequest body) {
		return noteEditService.create(body);
	}

	@GetMapping("/{id:\\d+}/links")
	public NoteLinksResponse links(@PathVariable Long id) {
		return noteLinkService.noteLinks(id);
	}
}

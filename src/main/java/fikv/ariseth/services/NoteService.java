package fikv.ariseth.services;

import java.util.List;

import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import fikv.ariseth.dtos.NoteDetailResponse;
import fikv.ariseth.dtos.NoteSummaryResponse;
import fikv.ariseth.entities.Note;
import fikv.ariseth.entities.User;
import fikv.ariseth.repositories.NoteRepository;

@Service
@Transactional
public class NoteService {

	private final NoteRepository noteRepository;
	private final CurrentUserService currentUserService;

	public NoteService(NoteRepository noteRepository, CurrentUserService currentUserService) {
		this.noteRepository = noteRepository;
		this.currentUserService = currentUserService;
	}

	@Transactional(readOnly = true)
	public List<NoteSummaryResponse> listMine() {
		User user = currentUserService.requireUser();
		return noteRepository.findByUserIdOrderByPathAsc(user.getId()).stream()
				.map(this::toSummary)
				.toList();
	}

	@Transactional(readOnly = true)
	public NoteDetailResponse getMine(Long id) {
		User user = currentUserService.requireUser();
		Note note = noteRepository.findByIdAndUserId(id, user.getId())
				.orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Note not found"));
		return toDetail(note);
	}

	@Transactional(readOnly = true)
	public long countMine() {
		User user = currentUserService.requireUser();
		return noteRepository.countByUserId(user.getId());
	}

	private NoteSummaryResponse toSummary(Note n) {
		return new NoteSummaryResponse(
				n.getId(),
				n.getPath(),
				n.getTitle(),
				n.getTags(),
				n.getDropboxModified(),
				n.getUpdatedTimestamp()
		);
	}

	private NoteDetailResponse toDetail(Note n) {
		return new NoteDetailResponse(
				n.getId(),
				n.getPath(),
				n.getTitle(),
				n.getBody(),
				n.getTags(),
				n.getDropboxModified(),
				n.getCreatedTimestamp(),
				n.getUpdatedTimestamp()
		);
	}
}

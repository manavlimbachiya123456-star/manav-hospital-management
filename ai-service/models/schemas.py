from pydantic import BaseModel, Field


class IngestText(BaseModel):
    patient_id: str = Field(min_length=1, max_length=64)
    doc_id: str = Field(min_length=1, max_length=64)
    title: str = Field(max_length=200)
    doc_date: str = Field(max_length=10)
    doc_type: str = Field(default="document", max_length=40)
    text: str = Field(min_length=1, max_length=200_000)


class SummaryRequest(BaseModel):
    patient_id: str = Field(min_length=1, max_length=64)


class AskRequest(BaseModel):
    patient_id: str = Field(min_length=1, max_length=64)
    question: str = Field(min_length=3, max_length=400)


class Source(BaseModel):
    source_id: str
    doc_id: str
    title: str
    date: str
    type: str


class AnswerResponse(BaseModel):
    answer: str
    sources: list[Source]


class SummaryResponse(BaseModel):
    summary: str
    sources: list[Source]
    doc_count: int
